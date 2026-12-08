import { loadFixture, setCode } from "@nomicfoundation/hardhat-toolbox/network-helpers";
import { expect } from "chai";
import { ethers } from "hardhat";
import { allowBitcoinInput, deployBridgeFixture, installBitcoinPrecompileMock } from "./fixtures";
import { ZeroAddress } from "ethers";
import hre from "hardhat";

describe("Chain Registration", function () {
  describe("Registering new chain with Owner", function () {
    it("Should revert new chain if not set by owner", async function () {
      await expect(
        bridge.connect(validators[0]).registerChain(chain1, 100, 100, validatorAddressChainData)
      ).to.be.revertedWith("Ownable: caller is not the owner");
    });

    it("Should revert if there is less than 4 validatorAddressChainData", async function () {
      const validatorAddressChainData_empty = new Array();

      await expect(bridge.connect(owner).registerChain(chain1, 100, 100, validatorAddressChainData_empty))
        .to.be.revertedWithCustomError(bridge, "InvalidData")
        .withArgs("ValidatorAddressChainData");
    });

    it("Should revert if validator's address is zero", async function () {
      const validatorAddressChainData_zeroAddress = validators.map((val: any, index: any) => ({
        addr: ZeroAddress,
        data: {
          key: [
            (4n * BigInt(index)).toString(),
            (4n * BigInt(index) + 1n).toString(),
            (4n * BigInt(index) + 2n).toString(),
            (4n * BigInt(index) + 3n).toString(),
          ],
        },
        keySignature: "0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef",
        keyFeeSignature: "0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890",
      }));

      await expect(
        bridge.connect(owner).registerChain(chain1, 100, 100, validatorAddressChainData_zeroAddress)
      ).to.be.revertedWithCustomError(bridge, "ZeroAddress");
    });

    it("Should revert Cardano chain proposal if validator message is not signed correctly", async function () {
      await setCode("0x0000000000000000000000000000000000002050", "0x60206000F3");

      await expect(
        bridge.connect(owner).registerChain(chain1, 100, 100, validatorAddressChainData)
      ).to.be.revertedWithCustomError(bridge, "InvalidSignature");
    });

    it("Should revert Nexus chain proposal if validator message is not signed correctly", async function () {
      await setCode("0x0000000000000000000000000000000000002060", "0x60206000F3");

      await expect(
        bridge.connect(owner).registerChain(chain2, 100, 100, validatorAddressChainData)
      ).to.be.revertedWithCustomError(bridge, "InvalidSignature");
    });

    it("Should revert Solana chain proposal if validator message is not signed correctly", async function () {
      await setCode("0x0000000000000000000000000000000000002070", "0x60206000F3");

      await expect(
        bridge.connect(owner).registerChain(chain3, 100, 100, validatorAddressChainData)
      ).to.be.revertedWithCustomError(bridge, "InvalidSignature");
    });

    it("Should add Solana chain if requested by owner", async function () {
      expect(await claims.isChainRegistered(chain3.id)).to.be.false;

      await bridge.connect(owner).registerChain(chain3, 100, 100, validatorAddressChainData);
      expect(await claims.isChainRegistered(chain3.id)).to.be.true;
      expect(await chainTokens.chainTokenQuantity(chain3.id)).to.be.equal(100);
      expect(await chainTokens.chainWrappedTokenQuantity(chain3.id)).to.be.equal(100);
    });

    it("Should add new chain if requested by owner", async function () {
      expect(await claims.isChainRegistered(chain1.id)).to.be.false;

      await bridge.connect(owner).registerChain(chain1, 100, 100, validatorAddressChainData);
      expect(await claims.isChainRegistered(chain1.id)).to.be.true;
      expect(await chainTokens.chainTokenQuantity(chain1.id)).to.be.equal(100);
      expect(await chainTokens.chainWrappedTokenQuantity(chain1.id)).to.be.equal(100);
    });

    it("Should update chain if requested by owner and chain already exists", async function () {
      expect(await claims.isChainRegistered(chain1.id)).to.be.false;

      await bridge.connect(owner).registerChain(chain1, 100, 100, validatorAddressChainData);
      expect(await claims.isChainRegistered(chain1.id)).to.be.true;
      expect(await bridge.getAllRegisteredChains()).to.have.length(1);
      expect((await bridge.getAllRegisteredChains())[0].id).to.equal(1);
      expect(await chainTokens.chainTokenQuantity(chain1.id)).to.equal(100); //it should not be changed
      expect(await chainTokens.chainWrappedTokenQuantity(chain1.id)).to.equal(100); //it should not be changed
      expect(await validatorsc.getValidatorsChainData(chain1.id)).to.have.length(5);
      expect((await validatorsc.getValidatorsChainData(chain1.id))[0].key[0]).to.equal(
        validatorAddressChainData[0].data.key[0]
      );

      const temp_validatorAddressChainData = structuredClone(validatorAddressChainData);
      temp_validatorAddressChainData[0].data.key[0] = BigInt(10);

      await bridge.connect(owner).registerChain(chain1, 10, 10, temp_validatorAddressChainData);
      expect(await claims.isChainRegistered(chain1.id)).to.be.true;
      expect(await bridge.getAllRegisteredChains()).to.have.length(1);
      expect((await bridge.getAllRegisteredChains())[0].id).to.equal(1);
      expect(await chainTokens.chainTokenQuantity(chain1.id)).to.equal(100); //it should not be changed
      expect(await chainTokens.chainWrappedTokenQuantity(chain1.id)).to.equal(100); //it should not be changed
      expect(await validatorsc.getValidatorsChainData(chain1.id)).to.have.length(5);
      expect((await validatorsc.getValidatorsChainData(chain1.id))[0].key[0]).to.equal(
        temp_validatorAddressChainData[0].data.key[0]
      );
    });

    it("Should set correct nextTimeoutBlock when chain is registered by owner", async function () {
      expect(await claims.nextTimeoutBlock(chain1.id)).to.equal(0);

      await bridge.connect(owner).registerChain(chain1, 100, 100, validatorAddressChainData);
      expect(await claims.nextTimeoutBlock(chain1.id)).to.equal(
        BigInt(await ethers.provider.getBlockNumber()) + (await claims.timeoutBlocksNumber())
      );
    });

    it("Should emit new chain registered when registered by owner after chain registration through governance", async function () {
      await expect(bridge.connect(owner).registerChain(chain1, 100, 100, validatorAddressChainData))
        .to.emit(registration, "newChainRegistered")
        .withArgs(1);
    });

    it("setChainAdditionalData should be allowed for owner", async function () {
      const [multisigAddr, feeAddr] = ["0xff0033", "0x0007788aa"];

      await expect(bridge.connect(owner).setChainAdditionalData(chain1.id, multisigAddr, feeAddr))
        .to.be.revertedWithCustomError(bridge, "ChainIsNotRegistered")
        .withArgs(chain1.id);

      await expect(
        bridge.connect(validators[0]).setChainAdditionalData(chain1.id, multisigAddr, feeAddr)
      ).to.be.revertedWith("Ownable: caller is not the owner");

      await bridge
        .connect(validators[0])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[0].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[1])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[1].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[2])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[2].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[3])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[3].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[4])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[4].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );

      await bridge.connect(owner).setChainAdditionalData(chain1.id, multisigAddr, feeAddr);

      const chains = await bridge.getAllRegisteredChains();
      expect(chains.length).to.equal(1);
      expect(chains[0].id).to.equal(1);
      expect(chains[0].addressMultisig).to.equal(multisigAddr);
      expect(chains[0].addressFeePayer).to.equal(feeAddr);
    });
  });

  describe("Registering new chain with Governance", function () {
    it("Should revert proposal if chain is already registered with Governance", async function () {
      await bridge
        .connect(validators[0])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[0].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[1])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[1].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[2])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[2].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );

      expect(await claims.isChainRegistered(chain1.id)).to.be.false;

      await bridge
        .connect(validators[3])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[3].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );

      expect(await claims.isChainRegistered(chain1.id)).to.be.false;

      await bridge
        .connect(validators[4])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[4].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );

      expect(await claims.isChainRegistered(chain1.id)).to.be.true;
      expect(await chainTokens.chainTokenQuantity(chain1.id)).to.be.equal(100);
      expect(await chainTokens.chainWrappedTokenQuantity(chain1.id)).to.be.equal(100);

      await expect(
        bridge
          .connect(validators[4])
          .registerChainGovernance(
            chain1.id,
            chain1.chainType,
            100,
            100,
            validatorAddressChainData[4].data,
            "0x7465737400000000000000000000000000000000000000000000000000000000",
            "0x7465737400000000000000000000000000000000000000000000000000000000"
          )
      )
        .to.be.revertedWithCustomError(bridge, "ChainAlreadyRegistered")
        .withArgs(chain1.id);
    });

    it("Should revert proposal if not sent by validator", async function () {
      await expect(
        bridge
          .connect(owner)
          .registerChainGovernance(
            chain1.id,
            chain1.chainType,
            100,
            100,
            validatorAddressChainData[0].data,
            "0x7465737400000000000000000000000000000000000000000000000000000000",
            "0x7465737400000000000000000000000000000000000000000000000000000000"
          )
      ).to.be.revertedWithCustomError(bridge, "NotValidator");
    });

    it("Should revert Cardano chain proposal if validator message is not signed correctly", async function () {
      await setCode("0x0000000000000000000000000000000000002050", "0x60206000F3");
      await expect(
        bridge
          .connect(validators[0])
          .registerChainGovernance(
            chain1.id,
            chain1.chainType,
            100,
            100,
            validatorAddressChainData[0].data,
            "0x7465737400000000000000000000000000000000000000000000000000000000",
            "0x7465737400000000000000000000000000000000000000000000000000000000"
          )
      ).to.be.revertedWithCustomError(bridge, "InvalidSignature");
    });

    it("Should revert Nexus chain proposal if validator message is not signed correctly", async function () {
      await setCode("0x0000000000000000000000000000000000002060", "0x60206000F3");

      await expect(
        bridge
          .connect(validators[0])
          .registerChainGovernance(
            chain2.id,
            chain2.chainType,
            100,
            100,
            validatorAddressChainData[0].data,
            "0x7465737400000000000000000000000000000000000000000000000000000000",
            "0x7465737400000000000000000000000000000000000000000000000000000000"
          )
      ).to.be.revertedWithCustomError(bridge, "InvalidSignature");
    });

    it("Should revert Solana chain proposal if validator message is not signed correctly", async function () {
      await setCode("0x0000000000000000000000000000000000002070", "0x60206000F3");

      await expect(
        bridge
          .connect(validators[0])
          .registerChainGovernance(
            chain3.id,
            chain3.chainType,
            100,
            100,
            validatorAddressChainData[0].data,
            "0x7465737400000000000000000000000000000000000000000000000000000000",
            "0x7465737400000000000000000000000000000000000000000000000000000000"
          )
      ).to.be.revertedWithCustomError(bridge, "InvalidSignature");
    });

    it("Should register Solana chain through governance with all validator votes", async function () {
      for (let i = 0; i < 4; i++) {
        await bridge
          .connect(validators[i])
          .registerChainGovernance(
            chain3.id,
            chain3.chainType,
            100,
            100,
            validatorAddressChainData[i].data,
            "0x7465737400000000000000000000000000000000000000000000000000000000",
            "0x7465737400000000000000000000000000000000000000000000000000000000"
          );
      }

      expect(await claims.isChainRegistered(chain3.id)).to.be.false;

      await expect(
        bridge
          .connect(validators[4])
          .registerChainGovernance(
            chain3.id,
            chain3.chainType,
            100,
            100,
            validatorAddressChainData[4].data,
            "0x7465737400000000000000000000000000000000000000000000000000000000",
            "0x7465737400000000000000000000000000000000000000000000000000000000"
          )
      )
        .to.emit(registration, "newChainRegistered")
        .withArgs(chain3.id);

      expect(await claims.isChainRegistered(chain3.id)).to.be.true;
      expect(await chainTokens.chainTokenQuantity(chain3.id)).to.be.equal(100);
      expect(await chainTokens.chainWrappedTokenQuantity(chain3.id)).to.be.equal(100);
    });

    it("Should emit new chain proposal", async function () {
      await expect(
        bridge
          .connect(validators[0])
          .registerChainGovernance(
            chain1.id,
            chain1.chainType,
            100,
            100,
            validatorAddressChainData[0].data,
            "0x7465737400000000000000000000000000000000000000000000000000000000",
            "0x7465737400000000000000000000000000000000000000000000000000000000"
          )
      )
        .to.emit(registration, "newChainProposal")
        .withArgs(1, validators[0].address);
    });

    it("Should add new chain if there are enough votes (100% of them)", async function () {
      await bridge
        .connect(validators[0])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[0].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[1])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[1].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[2])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[2].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[3])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[3].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );

      expect(await claims.isChainRegistered(chain1.id)).to.be.false;

      await bridge
        .connect(validators[4])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[0].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );

      expect(await claims.isChainRegistered(chain1.id)).to.be.true;
    });

    it("Should set correct nextTimeoutBlock when chain is registered with Governance", async function () {
      await bridge
        .connect(validators[0])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[0].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[1])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[1].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[2])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[2].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[3])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[3].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );

      expect(await claims.nextTimeoutBlock(1)).to.equal(BigInt(0));

      await bridge
        .connect(validators[4])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[0].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );

      expect(await claims.nextTimeoutBlock(1)).to.equal(
        BigInt(await ethers.provider.getBlockNumber()) + (await claims.timeoutBlocksNumber())
      );
    });

    it("Should emit new chain registered when registered by Governance", async function () {
      await bridge
        .connect(validators[0])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[0].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );

      await bridge
        .connect(validators[1])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[1].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );

      await bridge
        .connect(validators[2])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[2].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );

      await bridge
        .connect(validators[3])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[3].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );

      await expect(
        bridge
          .connect(validators[4])
          .registerChainGovernance(
            chain1.id,
            chain1.chainType,
            100,
            100,
            validatorAddressChainData[4].data,
            "0x7465737400000000000000000000000000000000000000000000000000000000",
            "0x7465737400000000000000000000000000000000000000000000000000000000"
          )
      )
        .to.emit(registration, "newChainRegistered")
        .withArgs(1);
    });

    it("Should list all registered chains", async function () {
      await bridge
        .connect(validators[0])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[0].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[1])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[1].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[2])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[2].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[3])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[3].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[4])
        .registerChainGovernance(
          chain1.id,
          chain1.chainType,
          100,
          100,
          validatorAddressChainData[4].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );

      await bridge
        .connect(validators[0])
        .registerChainGovernance(
          chain2.id,
          chain2.chainType,
          100,
          100,
          validatorAddressChainData[0].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[1])
        .registerChainGovernance(
          chain2.id,
          chain2.chainType,
          100,
          100,
          validatorAddressChainData[1].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[2])
        .registerChainGovernance(
          chain2.id,
          chain2.chainType,
          100,
          100,
          validatorAddressChainData[2].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[3])
        .registerChainGovernance(
          chain2.id,
          chain2.chainType,
          100,
          100,
          validatorAddressChainData[3].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );
      await bridge
        .connect(validators[4])
        .registerChainGovernance(
          chain2.id,
          chain2.chainType,
          100,
          100,
          validatorAddressChainData[4].data,
          "0x7465737400000000000000000000000000000000000000000000000000000000",
          "0x7465737400000000000000000000000000000000000000000000000000000000"
        );

      const chains = await bridge.getAllRegisteredChains();
      expect(chains.length).to.equal(2);
      expect(chains[0].id).to.equal(1);
      expect(chains[1].id).to.equal(2);

      const valids1 = await bridge.getValidatorsChainData(1);
      const valids2 = await bridge.getValidatorsChainData(2);
      expect(valids1.length).to.equal(5);
      expect(valids2.length).to.equal(5);

      for (let i = 0; i < validatorAddressChainData.length; i++) {
        expect(valids1[i].key[0]).to.equal(validatorAddressChainData[i].data.key[0]);
        expect(valids1[i].key[1]).to.equal(validatorAddressChainData[i].data.key[1]);
        expect(valids1[i].key[2]).to.equal(validatorAddressChainData[i].data.key[2]);
        expect(valids1[i].key[3]).to.equal(validatorAddressChainData[i].data.key[3]);

        expect(valids2[i].key[0]).to.equal(validatorAddressChainData[i].data.key[0]);
        expect(valids2[i].key[1]).to.equal(validatorAddressChainData[i].data.key[1]);
        expect(valids2[i].key[2]).to.equal(validatorAddressChainData[i].data.key[2]);
        expect(valids2[i].key[3]).to.equal(validatorAddressChainData[i].data.key[3]);
      }
    });

    it("Should not update Validators Cardano Data until length of the list with the new data doesn't match the number of validators", async function () {
      const registrationAddress = await registration.getAddress();

      const signer = await impersonateAsContractAndMintFunds(registrationAddress);

      validatorAddressChainData.push({
        addr: owner.address,
        data: {
          key: [BigInt(4 * 5), BigInt(4 * 5 + 1), BigInt(4 * 5 + 2), BigInt(4 * 5 + 3)],
        },
        keySignature: "0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef",
        keyFeeSignature: "0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890",
      });

      await expect(validatorsc.connect(signer).setValidatorsChainData(1, validatorAddressChainData))
        .to.revertedWithCustomError(validatorsc, "InvalidData")
        .withArgs("Validators count");

      const data3 = await validatorsc.connect(validators[0]).getValidatorsChainData(1);
      expect(validatorAddressChainData.length).to.be.greaterThan(validators.length);
      expect(data3.length).to.equal(0);

      validatorAddressChainData.pop();

      expect(validatorAddressChainData.length).to.equal(validators.length);

      await hre.network.provider.request({
        method: "hardhat_stopImpersonatingAccount",
        params: [registrationAddress],
      });
    });
  });

  async function impersonateAsContractAndMintFunds(contractAddress: string) {
    const address = await contractAddress.toLowerCase();
    // impersonate as an contract on specified address
    await hre.network.provider.request({
      method: "hardhat_impersonateAccount",
      params: [address],
    });

    const signer = await ethers.getSigner(address);
    // minting 100000000000000000000 tokens to signer
    await ethers.provider.send("hardhat_setBalance", [signer.address, "0x56BC75E2D63100000"]);

    return signer;
  }

  describe("Bitcoin chain registration", function () {
    // proof of possession message: same as for Cardano and Solana (32 bytes, hex)
    const pop = (addr: string) => ethers.solidityPackedKeccak256(["string", "address"], ["Hello world of apex-bridge:", addr]);
    const paymentSig = (i: number) => ethers.hexlify(ethers.toUtf8Bytes(`payment-pop-${i}`.padEnd(64, "0")));
    const feeSig = (i: number) => ethers.hexlify(ethers.toUtf8Bytes(`fee-pop-${i}`.padEnd(64, "0")));

    function bitcoinData(overrides: { swap?: boolean } = {}) {
      return validatorAddressChainData.map((d: any, i: number) => ({
        ...d,
        keySignature: overrides.swap ? feeSig(i) : paymentSig(i),
        keyFeeSignature: overrides.swap ? paymentSig(i) : feeSig(i),
      }));
    }

    async function allowAllPops(mock: any) {
      for (let i = 0; i < validatorAddressChainData.length; i++) {
        const d = validatorAddressChainData[i];
        await allowBitcoinInput(mock, pop(d.addr), paymentSig(i), d.data.key[0], false);
        await allowBitcoinInput(mock, pop(d.addr), feeSig(i), d.data.key[1], false);
      }
    }

    it("Should register Bitcoin chain if both proofs of possession are valid", async function () {
      const mock = await installBitcoinPrecompileMock(true);
      await allowAllPops(mock);

      expect(await claims.isChainRegistered(chain4.id)).to.be.false;
      await bridge.connect(owner).registerChain(chain4, 100, 100, bitcoinData());
      expect(await claims.isChainRegistered(chain4.id)).to.be.true;
      expect(await chainTokens.chainTokenQuantity(chain4.id)).to.be.equal(100);
    });

    it("Should revert Bitcoin chain if payment key proof of possession is invalid", async function () {
      const mock = await installBitcoinPrecompileMock(true);
      await allowAllPops(mock);

      const data = bitcoinData();
      data[2].keySignature = feeSig(7);

      await expect(bridge.connect(owner).registerChain(chain4, 100, 100, data)).to.be.revertedWithCustomError(
        bridge,
        "InvalidSignature"
      );
    });

    it("Should revert Bitcoin chain if fee key proof of possession is invalid", async function () {
      const mock = await installBitcoinPrecompileMock(true);
      await allowAllPops(mock);

      const data = bitcoinData();
      data[3].keyFeeSignature = paymentSig(7);

      await expect(bridge.connect(owner).registerChain(chain4, 100, 100, data)).to.be.revertedWithCustomError(
        bridge,
        "InvalidSignature"
      );
    });

    it("Should revert Bitcoin chain if payment and fee proofs are swapped", async function () {
      const mock = await installBitcoinPrecompileMock(true);
      await allowAllPops(mock);

      await expect(
        bridge.connect(owner).registerChain(chain4, 100, 100, bitcoinData({ swap: true }))
      ).to.be.revertedWithCustomError(bridge, "InvalidSignature");
    });

    it("Should revert Bitcoin chain if precompile rejects the proof of possession", async function () {
      await setCode("0x0000000000000000000000000000000000002080", "0x60206000F3");

      await expect(bridge.connect(owner).registerChain(chain4, 100, 100, bitcoinData())).to.be.revertedWithCustomError(
        bridge,
        "InvalidSignature"
      );
    });

    it("Should revert Bitcoin chain if a proof of possession is not 64 bytes", async function () {
      const data = bitcoinData();
      data[0].keySignature = data[0].keySignature.slice(0, -2);

      await expect(bridge.connect(owner).registerChain(chain4, 100, 100, data)).to.be.revertedWithCustomError(
        bridge,
        "InvalidSignature"
      );
    });

    it("Should revert Bitcoin chain with more than 20 validators", async function () {
      const data = Array.from({ length: 21 }, (_, i) => validatorAddressChainData[i % validatorAddressChainData.length]);

      await expect(bridge.connect(owner).registerChain(chain4, 100, 100, data))
        .to.be.revertedWithCustomError(bridge, "InvalidData")
        .withArgs("TooManyBitcoinValidators");
    });

    it("Should revert Bitcoin chain if payment and fee keys of a validator are equal", async function () {
      const data = bitcoinData();
      data[1].data = { key: [...data[1].data.key] };
      data[1].data.key[1] = data[1].data.key[0];

      await expect(bridge.connect(owner).registerChain(chain4, 100, 100, data))
        .to.be.revertedWithCustomError(bridge, "InvalidData")
        .withArgs("BitcoinKeysMustDiffer");
    });

    it("Should not allow re-registering a Bitcoin chain as Cardano", async function () {
      await bridge.connect(owner).registerChain(chain4, 100, 100, bitcoinData());
      const asCardano = { ...chain4, chainType: 0 };

      await expect(bridge.connect(owner).registerChain(asCardano, 100, 100, validatorAddressChainData))
        .to.be.revertedWithCustomError(bridge, "InvalidData")
        .withArgs("chainType");
    });

    it("Should not allow re-registering a Cardano chain as Bitcoin", async function () {
      await bridge.connect(owner).registerChain(chain1, 100, 100, validatorAddressChainData);
      const asBitcoin = { ...chain1, chainType: 3 };

      await expect(bridge.connect(owner).registerChain(asBitcoin, 100, 100, bitcoinData()))
        .to.be.revertedWithCustomError(bridge, "InvalidData")
        .withArgs("chainType");
    });

    it("Should still allow re-registering a Bitcoin chain as Bitcoin", async function () {
      await bridge.connect(owner).registerChain(chain4, 100, 100, bitcoinData());
      await bridge.connect(owner).registerChain(chain4, 100, 100, bitcoinData());
      expect(await claims.isChainRegistered(chain4.id)).to.be.true;
    });

    it("Should allow equal payment and fee keys on a Cardano chain", async function () {
      const data = validatorAddressChainData.map((d: any) => ({ ...d, data: { key: [1, 1, 2, 3] } }));
      await bridge.connect(owner).registerChain(chain1, 100, 100, data);
      expect(await claims.isChainRegistered(chain1.id)).to.be.true;
    });

    it("Should register Bitcoin chain through governance with all validator votes", async function () {
      const mock = await installBitcoinPrecompileMock(true);
      await allowAllPops(mock);
      const data = bitcoinData();

      for (let i = 0; i < 5; i++) {
        await bridge
          .connect(validators[i])
          .registerChainGovernance(
            chain4.id,
            chain4.chainType,
            100,
            100,
            data[i].data,
            data[i].keySignature,
            data[i].keyFeeSignature
          );
      }

      expect(await claims.isChainRegistered(chain4.id)).to.be.true;
    });

    it("Should revert Bitcoin governance proposal if proof of possession is invalid", async function () {
      const mock = await installBitcoinPrecompileMock(true);
      await allowAllPops(mock);
      const data = bitcoinData({ swap: true });

      await expect(
        bridge
          .connect(validators[0])
          .registerChainGovernance(
            chain4.id,
            chain4.chainType,
            100,
            100,
            data[0].data,
            data[0].keySignature,
            data[0].keyFeeSignature
          )
      ).to.be.revertedWithCustomError(bridge, "InvalidSignature");
    });
  });

  let bridge: any;
  let claimsHelper: any;
  let claims: any;
  let chainTokens: any;
  let owner: any;
  let chain4: any;
  let chain1: any;
  let chain2: any;
  let chain3: any;
  let registration: any;
  let validatorsc: any;
  let validatorAddressChainData: any;
  let validators: any;

  beforeEach(async function () {
    const fixture = await loadFixture(deployBridgeFixture);

    bridge = fixture.bridge;
    claimsHelper = fixture.claimsHelper;
    claims = fixture.claims;
    chainTokens = fixture.chainTokens;
    owner = fixture.owner;
    chain1 = fixture.chain1;
    chain2 = fixture.chain2;
    chain3 = fixture.chain3;
    chain4 = fixture.chain4;
    registration = fixture.registration;
    validatorsc = fixture.validatorsc;
    validatorAddressChainData = fixture.validatorAddressChainData;
    validators = fixture.validators;
  });
});
